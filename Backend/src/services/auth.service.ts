import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { OAuth2Client } from "google-auth-library";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { refreshTokenDao } from "../dao/refreshToken.dao";
import { userDao, type UserConsentRecord } from "../dao/user.dao";
import { ContentPage } from "../models/contentPage.model";
import type { UserDocument } from "../models/user.model";
import type {
  ClientContext,
  OtpPurpose,
  PublicUser,
} from "../types/auth.types";
import { AppError } from "../types/common";
import { mailerService } from "./mailer.service";
import { notificationService } from "./notification.service";
import { otpService } from "./otp.service";
import { tokenService } from "./token.service";
import { tokenBlacklistService } from "./tokenBlacklist.service";
import { disconnectUserSockets } from "../realtime/socket";

const BCRYPT_COST = 12;
const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;
const INVALID_CREDENTIALS_MESSAGE = "Invalid email or password";
const GENERIC_FORGOT_PASSWORD_MESSAGE =
  "If an account with that email exists, a password reset code has been sent.";

const googleClient = env.GOOGLE_CLIENT_ID
  ? new OAuth2Client(env.GOOGLE_CLIENT_ID)
  : null;

export const toPublicUser = (user: UserDocument): PublicUser => ({
  id: user._id.toString(),
  name: user.name,
  email: user.email,
  phone: user.phone ?? null,
  avatarUrl: user.avatarUrl ?? null,
  role: user.role,
  emailVerified: user.emailVerified,
  isActive: user.isActive,
  hasPassword: Boolean(user.passwordHash) || !Boolean(user.googleId),
  googleLinked: Boolean(user.googleId),
  notificationPreferences: {
    orderEmails: true,
    offerEmails: Boolean(user.notificationPreferences?.offerEmails),
  },
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

const issueSession = async (
  user: UserDocument,
  context: ClientContext
): Promise<{
  user: PublicUser;
  accessToken: string;
  refreshToken: string;
}> => {
  const userId = user._id.toString();
  const accessToken = tokenService.signAccessToken(userId, user.role);
  const refreshToken = tokenService.generateRefreshToken();
  const tokenHash = tokenService.hashToken(refreshToken);

  await refreshTokenDao.createToken({
    userId: user._id,
    tokenHash,
    expiresAt: tokenService.getRefreshTokenExpiresAt(),
    userAgent: context.userAgent,
    ip: context.ip,
  });

  return {
    user: toPublicUser(user),
    accessToken,
    refreshToken,
  };
};

const resolvePublishedLegalVersions = async (): Promise<{
  termsVersion: string | null;
  privacyPolicyVersion: string | null;
}> => {
  try {
    const pages = await ContentPage.find({
      slug: { $in: ["terms", "privacy-policy"] },
      isPublished: true,
    })
      .select("slug publishedAt updatedAt")
      .lean();
    const toVer = (p?: { publishedAt?: Date | null; updatedAt?: Date }) => {
      if (!p) return null;
      const dt = p.publishedAt ?? p.updatedAt;
      return dt ? new Date(dt).toISOString().slice(0, 10) : null;
    };
    const terms = pages.find((p) => p.slug === "terms");
    const privacy = pages.find((p) => p.slug === "privacy-policy");
    return {
      termsVersion: toVer(terms),
      privacyPolicyVersion: toVer(privacy),
    };
  } catch {
    return { termsVersion: null, privacyPolicyVersion: null };
  }
};

export const authService = {
  async issueConsentToken(input: {
    termsAccepted: boolean;
    privacyPolicyAccepted: boolean;
    termsVersion?: string | null;
    privacyPolicyVersion?: string | null;
    source: "login_page_google" | "register_page_google";
  }): Promise<{ consentToken: string; termsVersion: string | null; privacyPolicyVersion: string | null }> {
    if (input.termsAccepted !== true || input.privacyPolicyAccepted !== true) {
      throw new AppError(
        400,
        "Please accept the Terms & Conditions and Privacy Policy to continue.",
        "CONSENT_REQUIRED"
      );
    }

    const published = await resolvePublishedLegalVersions();
    if (
      (input.termsVersion !== undefined &&
        published.termsVersion !== null &&
        input.termsVersion !== published.termsVersion) ||
      (input.privacyPolicyVersion !== undefined &&
        published.privacyPolicyVersion !== null &&
        input.privacyPolicyVersion !== published.privacyPolicyVersion)
    ) {
      throw new AppError(
        409,
        "Legal policy version has changed. Please review and accept the latest documents.",
        "POLICY_VERSION_OUTDATED"
      );
    }

    const consentToken = jwt.sign(
      {
        kind: "legal_consent",
        termsVersion: published.termsVersion,
        privacyPolicyVersion: published.privacyPolicyVersion,
        source: input.source,
        jti: crypto.randomUUID(),
      },
      env.JWT_SECRET,
      { expiresIn: "15m" }
    );

    return {
      consentToken,
      termsVersion: published.termsVersion,
      privacyPolicyVersion: published.privacyPolicyVersion,
    };
  },

  async register(input: {
    name: string;
    email: string;
    password: string;
    termsAccepted?: boolean;
    privacyPolicyAccepted?: boolean;
    termsVersion?: string | null;
    privacyPolicyVersion?: string | null;
  }): Promise<{ message: string }> {
    if (input.termsAccepted !== true || input.privacyPolicyAccepted !== true) {
      throw new AppError(
        400,
        "Please accept the Terms & Conditions and Privacy Policy to continue.",
        "CONSENT_REQUIRED"
      );
    }

    const { termsVersion, privacyPolicyVersion } =
      await resolvePublishedLegalVersions();
    if (
      (input.termsVersion !== undefined &&
        termsVersion !== null &&
        input.termsVersion !== termsVersion) ||
      (input.privacyPolicyVersion !== undefined &&
        privacyPolicyVersion !== null &&
        input.privacyPolicyVersion !== privacyPolicyVersion)
    ) {
      throw new AppError(
        409,
        "Legal policy version has changed. Please review and accept the latest documents.",
        "POLICY_VERSION_OUTDATED"
      );
    }

    const consent: UserConsentRecord = {
      termsAccepted: true,
      privacyPolicyAccepted: true,
      termsVersion,
      privacyPolicyVersion,
      consentMethod: "EMAIL",
      consentedAt: new Date(),
      consentSource: "register_page",
    };

    const existing = await userDao.findByEmail(input.email);
    if (existing) {
      if (!existing.emailVerified && !existing.googleId) {
        const passwordHash = await bcrypt.hash(input.password, BCRYPT_COST);
        const updated = await userDao.updateUnverifiedRegistration(existing._id, {
          name: input.name,
          passwordHash,
          consent,
        });
        const target = updated ?? existing;

        await otpService.generateAndSendOtp(
          target._id,
          target.email,
          input.name,
          "verify_email",
          true
        );

        return {
          message:
            "Registration successful. Please check your email for the 6-digit verification code.",
        };
      }

      throw new AppError(
        409,
        "An account with this email already exists",
        "EMAIL_EXISTS"
      );
    }

    const passwordHash = await bcrypt.hash(input.password, BCRYPT_COST);
    const user = await userDao.createUser({
      name: input.name,
      email: input.email,
      passwordHash,
      emailVerified: false,
      consent,
    });

    await otpService.generateAndSendOtp(
      user._id,
      user.email,
      user.name,
      "verify_email",
      false
    );

    void mailerService
      .sendAdminNewCustomerEmail({
        userId: user._id.toString(),
        name: user.name,
        email: user.email,
      })
      .catch(() => {});

    return {
      message:
        "Registration successful. Please check your email for the 6-digit verification code.",
    };
  },

  async verifyEmail(
    input: { email: string; otp: string },
    context: ClientContext
  ): Promise<{
    user: PublicUser;
    accessToken: string;
    refreshToken: string;
  }> {
    const user = await userDao.findByEmail(input.email, true);
    if (!user) {
      throw new AppError(400, "Invalid or expired verification code", "INVALID_OTP");
    }

    if (!user.isActive) {
      throw new AppError(403, "Account is deactivated", "ACCOUNT_INACTIVE");
    }

    if (user.emailVerified) {
      throw new AppError(400, "Email is already verified", "ALREADY_VERIFIED");
    }

    await otpService.verifyAndConsumeOtp(user._id, "verify_email", input.otp);

    const verifiedUser = await userDao.markEmailVerified(user._id);
    if (!verifiedUser) {
      throw new AppError(404, "User not found");
    }

    void notificationService.notifyCustomerRegistered({
      customerId: verifiedUser._id.toString(),
      name: verifiedUser.name,
      email: verifiedUser.email,
    });

    void mailerService
      .sendWelcomeEmail(
        verifiedUser.email,
        verifiedUser.name,
        verifiedUser._id.toString()
      )
      .catch(() => {});

    const withPassword = await userDao.findById(verifiedUser._id, true);
    return issueSession(withPassword ?? verifiedUser, context);
  },

  async resendOtp(input: {
    email: string;
    purpose: OtpPurpose;
  }): Promise<{ message: string }> {
    const user = await userDao.findByEmail(input.email);

    if (input.purpose === "reset_password") {
      if (user && user.isActive) {
        await otpService.generateAndSendOtp(
          user._id,
          user.email,
          user.name,
          "reset_password",
          true
        );
      }
      return { message: GENERIC_FORGOT_PASSWORD_MESSAGE };
    }

    if (!user || !user.isActive) {
      return {
        message:
          "If an unverified account exists, a verification code has been sent.",
      };
    }

    if (user.emailVerified) {
      throw new AppError(400, "Email is already verified", "ALREADY_VERIFIED");
    }

    await otpService.generateAndSendOtp(
      user._id,
      user.email,
      user.name,
      "verify_email",
      true
    );

    return { message: "Verification code sent." };
  },

  async login(
    input: { email: string; password: string },
    context: ClientContext
  ): Promise<{
    user: PublicUser;
    accessToken: string;
    refreshToken: string;
  }> {
    const user = await userDao.findByEmail(input.email, true);
    if (!user) {
      throw new AppError(401, INVALID_CREDENTIALS_MESSAGE, "INVALID_CREDENTIALS");
    }

    const now = new Date();
    if (user.lockUntil && user.lockUntil.getTime() > now.getTime()) {
      throw new AppError(
        423,
        "Account is temporarily locked due to too many failed login attempts. Please try again in 15 minutes.",
        "ACCOUNT_LOCKED"
      );
    }

    if (!user.isActive) {
      throw new AppError(403, "Account is deactivated", "ACCOUNT_INACTIVE");
    }

    if (!user.passwordHash) {
      throw new AppError(401, INVALID_CREDENTIALS_MESSAGE, "INVALID_CREDENTIALS");
    }

    const isPasswordValid = await bcrypt.compare(
      input.password,
      user.passwordHash
    );

    if (!isPasswordValid) {
      const priorAttempts =
        user.lockUntil && user.lockUntil.getTime() <= now.getTime()
          ? 0
          : user.failedLoginAttempts;
      const nextAttempts = priorAttempts + 1;
      const nextLockUntil =
        nextAttempts >= MAX_FAILED_LOGIN_ATTEMPTS
          ? new Date(now.getTime() + LOCK_DURATION_MS)
          : null;

      await userDao.recordFailedLogin(user._id, nextAttempts, nextLockUntil);

      throw new AppError(401, INVALID_CREDENTIALS_MESSAGE, "INVALID_CREDENTIALS");
    }

    if (user.failedLoginAttempts > 0 || user.lockUntil !== null) {
      await userDao.resetLoginFailures(user._id);
      user.failedLoginAttempts = 0;
      user.lockUntil = null;
    }

    if (!user.emailVerified) {
      await otpService.generateAndSendOtp(
        user._id,
        user.email,
        user.name,
        "verify_email",
        false
      );
      throw new AppError(
        403,
        "Email is not verified. A new verification code has been sent to your email.",
        "EMAIL_NOT_VERIFIED"
      );
    }

    return issueSession(user, context);
  },

  async googleLogin(
    idToken: string,
    context: ClientContext,
    consentMeta?: {
      consentToken?: string;
      consentInitiated?: boolean;
      consentSource?: string;
    }
  ): Promise<{
    user: PublicUser;
    accessToken: string;
    refreshToken: string;
  }> {
    if (!googleClient || !env.GOOGLE_CLIENT_ID) {
      throw new AppError(
        503,
        "Google login is not configured on the server",
        "GOOGLE_NOT_CONFIGURED"
      );
    }

    let ticket;
    try {
      ticket = await googleClient.verifyIdToken({
        idToken,
        audience: env.GOOGLE_CLIENT_ID,
      });
    } catch {
      throw new AppError(401, "Invalid Google ID token", "INVALID_GOOGLE_TOKEN");
    }

    const payload = ticket.getPayload();
    if (!payload || !payload.sub || !payload.email || payload.email_verified !== true) {
      throw new AppError(
        401,
        "Google account email is not verified",
        "GOOGLE_EMAIL_UNVERIFIED"
      );
    }

    const { termsVersion, privacyPolicyVersion } =
      await resolvePublishedLegalVersions();

    let verifiedConsentSource: string | null = null;
    let hasValidConsentProof = false;
    if (consentMeta?.consentToken) {
      try {
        const decoded = jwt.verify(consentMeta.consentToken, env.JWT_SECRET) as {
          kind?: string;
          termsVersion?: string | null;
          privacyPolicyVersion?: string | null;
          source?: string;
        };
        if (
          decoded.kind === "legal_consent" &&
          decoded.termsVersion === termsVersion &&
          decoded.privacyPolicyVersion === privacyPolicyVersion
        ) {
          hasValidConsentProof = true;
          verifiedConsentSource =
            consentMeta.consentSource === "google_oauth"
              ? "google_oauth"
              : decoded.source === "register_page_google"
                ? "register_page_google"
                : "login_page_google";
        }
      } catch {
        throw new AppError(
          400,
          "Legal consent verification expired. Please accept Terms & Conditions and Privacy Policy again.",
          "INVALID_CONSENT_TOKEN"
        );
      }
    } else if (
      consentMeta?.consentSource === "google_oauth" &&
      consentMeta?.consentInitiated === true
    ) {
      if (!termsVersion || !privacyPolicyVersion) {
        throw new AppError(
          503,
          "Published Terms & Conditions and Privacy Policy are required before registering.",
          "LEGAL_POLICY_UNAVAILABLE"
        );
      }
      hasValidConsentProof = true;
      verifiedConsentSource = "google_oauth";
    }

    const email = payload.email.toLowerCase();
    let user = await userDao.findByGoogleId(payload.sub);

    if (!user) {
      const byEmail = await userDao.findByEmail(email, true);
      if (byEmail) {
        if (!byEmail.isActive) {
          throw new AppError(403, "Account is deactivated", "ACCOUNT_INACTIVE");
        }
        user = await userDao.linkGoogleId(byEmail._id, payload.sub);
      } else {
        if (!hasValidConsentProof) {
          throw new AppError(
            400,
            "Please accept the Terms & Conditions and Privacy Policy before continuing with Google.",
            "CONSENT_REQUIRED"
          );
        }
        const displayName =
          payload.name?.trim() || email.split("@")[0] || "Customer";
        user = await userDao.createUser({
          name: displayName,
          email,
          googleId: payload.sub,
          emailVerified: true,
          consent: {
            termsAccepted: true,
            privacyPolicyAccepted: true,
            termsVersion,
            privacyPolicyVersion,
            consentMethod: "GOOGLE",
            consentedAt: new Date(),
            consentSource: verifiedConsentSource || "login_page_google",
          },
        });
        if (user) {
          void notificationService.notifyCustomerRegistered({
            customerId: user._id.toString(),
            name: user.name,
            email: user.email,
          });
        }
      }
    }

    if (!user) {
      throw new AppError(500, "Failed to authenticate with Google");
    }

    if (!user.isActive) {
      throw new AppError(403, "Account is deactivated", "ACCOUNT_INACTIVE");
    }

    // Record consent only if server-verified consentToken is present AND user has not already consented to current versions
    const needsConsentUpdate =
      !user.termsAccepted ||
      !user.privacyPolicyAccepted ||
      user.termsVersion !== termsVersion ||
      user.privacyPolicyVersion !== privacyPolicyVersion;

    if (hasValidConsentProof && needsConsentUpdate) {
      const updated = await userDao.recordConsent(user._id, {
        termsAccepted: true,
        privacyPolicyAccepted: true,
        termsVersion,
        privacyPolicyVersion,
        consentMethod: "GOOGLE",
        consentedAt: new Date(),
        consentSource: verifiedConsentSource || "login_page_google",
      });
      if (updated) user = updated;
    }

    const withPasswordFlag = await userDao.findById(user._id, true);
    return issueSession(withPasswordFlag ?? user, context);
  },

  async refresh(
    rawRefreshToken: string | undefined,
    context: ClientContext
  ): Promise<{
    user: PublicUser;
    accessToken: string;
    refreshToken: string;
  }> {
    if (!rawRefreshToken) {
      throw new AppError(401, "Refresh token is required", "NO_REFRESH_TOKEN");
    }

    const tokenHash = tokenService.hashToken(rawRefreshToken);
    const existingToken = await refreshTokenDao.findByTokenHash(tokenHash);

    if (!existingToken) {
      throw new AppError(401, "Invalid refresh token", "INVALID_REFRESH_TOKEN");
    }

    if (existingToken.revokedAt !== null) {
      // Reuse of a rotated/revoked token: revoke all sessions for this user.
      await refreshTokenDao.revokeAllByUserId(existingToken.userId);
      throw new AppError(
        401,
        "Refresh token reuse detected. Please log in again.",
        "TOKEN_REUSE_DETECTED"
      );
    }

    if (existingToken.expiresAt.getTime() <= Date.now()) {
      await refreshTokenDao.revokeById(existingToken._id);
      throw new AppError(401, "Refresh token expired", "REFRESH_TOKEN_EXPIRED");
    }

    const user = await userDao.findById(existingToken.userId, true);
    if (!user || !user.isActive) {
      await refreshTokenDao.revokeAllByUserId(existingToken.userId);
      throw new AppError(401, "User session is invalid", "INVALID_SESSION");
    }

    await refreshTokenDao.revokeById(existingToken._id);
    return issueSession(user, context);
  },

  async logout(
    rawRefreshToken: string | undefined,
    rawAccessToken?: string
  ): Promise<{ message: string }> {
    let userIdToDisconnect: string | null = null;

    if (rawAccessToken) {
      try {
        const payload = tokenService.verifyAccessToken(rawAccessToken);
        await tokenBlacklistService.revokeAccessToken(payload);
        userIdToDisconnect = payload.sub;
      } catch (err) {
        // Re-throw 503 if Redis is unavailable so logout fails closed on blacklist failure;
        // ignore JWT expiration/malformed errors so expired sessions can still log out.
        if (err instanceof AppError && err.statusCode === 503) {
          throw err;
        }
      }
    }

    if (rawRefreshToken) {
      const tokenHash = tokenService.hashToken(rawRefreshToken);
      const existingToken = await refreshTokenDao.findByTokenHash(tokenHash);
      if (existingToken) {
        if (!userIdToDisconnect) {
          userIdToDisconnect = existingToken.userId.toString();
        }
        if (existingToken.revokedAt === null) {
          await refreshTokenDao.revokeById(existingToken._id);
        }
      }
    }

    if (userIdToDisconnect) {
      disconnectUserSockets(userIdToDisconnect);
    }

    return { message: "Logged out successfully" };
  },

  async logoutAll(userId: string): Promise<{ message: string }> {
    await refreshTokenDao.revokeAllByUserId(userId);
    await tokenBlacklistService.revokeAllUserAccessTokens(userId);
    disconnectUserSockets(userId);
    return { message: "Logged out from all devices" };
  },

  async forgotPassword(email: string): Promise<{ message: string }> {
    const user = await userDao.findByEmail(email);
    if (user && user.isActive) {
      await otpService.generateAndSendOtp(
        user._id,
        user.email,
        user.name,
        "reset_password",
        false
      );
    }
    return { message: GENERIC_FORGOT_PASSWORD_MESSAGE };
  },

  async resetPassword(input: {
    email: string;
    otp: string;
    newPassword: string;
  }): Promise<{ message: string }> {
    const user = await userDao.findByEmail(input.email);
    if (!user || !user.isActive) {
      throw new AppError(400, "Invalid or expired verification code", "INVALID_OTP");
    }

    await otpService.verifyAndConsumeOtp(user._id, "reset_password", input.otp);

    const passwordHash = await bcrypt.hash(input.newPassword, BCRYPT_COST);
    await userDao.updatePasswordHash(user._id, passwordHash);
    await refreshTokenDao.revokeAllByUserId(user._id);

    return { message: "Password has been reset successfully." };
  },

  async updateMe(userId: string, name: string): Promise<{ user: PublicUser }> {
    const updated = await userDao.updateName(userId, name);
    if (!updated) {
      throw new AppError(404, "User not found");
    }
    const withPasswordFlag = await userDao.findById(updated._id, true);
    return { user: toPublicUser(withPasswordFlag ?? updated) };
  },

  async changePassword(
    userId: string,
    input: { currentPassword: string; newPassword: string }
  ): Promise<{ message: string }> {
    const user = await userDao.findById(userId, true);
    if (!user || !user.isActive) {
      throw new AppError(404, "User not found");
    }

    if (user.role === "admin") {
      throw new AppError(
        403,
        "Admins must update their password through the Admin Account endpoint.",
        "USE_ADMIN_ACCOUNT_ENDPOINT"
      );
    }

    if (!user.passwordHash) {
      throw new AppError(
        400,
        "Your account does not have a password set yet. Use Forgot Password to create one.",
        "NO_PASSWORD_SET"
      );
    }

    const isMatch = await bcrypt.compare(
      input.currentPassword,
      user.passwordHash
    );
    if (!isMatch) {
      throw new AppError(
        401,
        "Current password is incorrect",
        "INVALID_CURRENT_PASSWORD"
      );
    }

    const passwordHash = await bcrypt.hash(input.newPassword, BCRYPT_COST);
    await userDao.updatePasswordHash(user._id, passwordHash);
    await refreshTokenDao.revokeAllByUserId(user._id);

    return { message: "Password updated successfully." };
  },
};
