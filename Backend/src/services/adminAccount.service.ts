import bcrypt from "bcryptjs";
import { refreshTokenDao } from "../dao/refreshToken.dao";
import { userDao } from "../dao/user.dao";
import type { UserDocument } from "../models/user.model";
import type { UserRole } from "../types/auth.types";
import { AppError } from "../types/common";
import type {
  AdminAccountUpdateBody,
  AdminChangePasswordBody,
} from "../validators/adminAccount.validator";
import { auditLogService } from "./auditLog.service";
import type { AdminContext } from "./catalogue.service";
import { mailerService } from "./mailer.service";
import { profileAvatarService } from "./profileAvatar.service";

const BCRYPT_COST = 12;
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;

export interface AdminAccountProfile {
  name: string;
  email: string;
  avatarUrl: string | null;
  emailVerified: boolean;
  role: UserRole;
  lastPasswordChangedAt: Date | null;
  createdAt: Date;
}

const toAdminAccountProfile = (user: UserDocument): AdminAccountProfile => ({
  name: user.name,
  email: user.email,
  avatarUrl: user.avatarUrl ?? null,
  emailVerified: user.emailVerified,
  role: user.role,
  lastPasswordChangedAt: user.lastPasswordChangedAt ?? null,
  createdAt: user.createdAt,
});

export const adminAccountService = {
  async getAccount(adminId: string): Promise<AdminAccountProfile> {
    const user = await userDao.findById(adminId, false);
    if (!user || !user.isActive) {
      throw new AppError(404, "Admin account not found", "NOT_FOUND");
    }
    return toAdminAccountProfile(user);
  },

  async updateAccountName(
    adminId: string,
    body: AdminAccountUpdateBody,
    ctx: AdminContext
  ): Promise<AdminAccountProfile> {
    const existing = await userDao.findById(adminId, false);
    if (!existing || !existing.isActive) {
      throw new AppError(404, "Admin account not found", "NOT_FOUND");
    }

    const updated = await userDao.updateName(adminId, body.name);
    if (!updated) {
      throw new AppError(404, "Admin account not found", "NOT_FOUND");
    }

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "ADMIN_PROFILE_UPDATE",
      entityType: "auth",
      entityId: adminId,
      before: { name: existing.name },
      after: { name: updated.name },
      ip: ctx.ip,
    });

    return toAdminAccountProfile(updated);
  },

  async uploadAvatar(
    adminId: string,
    file: Express.Multer.File | undefined,
    ctx: AdminContext
  ): Promise<AdminAccountProfile> {
    const { updated, previousPublicId } = await profileAvatarService.uploadAvatar(
      adminId,
      file
    );

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "ADMIN_AVATAR_UPDATE",
      entityType: "auth",
      entityId: adminId,
      before: { hadAvatar: Boolean(previousPublicId) },
      after: { hasAvatar: Boolean(updated.avatarPublicId) },
      ip: ctx.ip,
    });

    return toAdminAccountProfile(updated);
  },

  async removeAvatar(
    adminId: string,
    ctx: AdminContext
  ): Promise<AdminAccountProfile> {
    const { updated, previousPublicId } = await profileAvatarService.removeAvatar(adminId);

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "ADMIN_AVATAR_DELETE",
      entityType: "auth",
      entityId: adminId,
      before: { hadAvatar: Boolean(previousPublicId) },
      after: { hasAvatar: false },
      ip: ctx.ip,
    });

    return toAdminAccountProfile(updated);
  },

  async changePassword(
    adminId: string,
    body: AdminChangePasswordBody,
    ctx: AdminContext
  ): Promise<{ message: string }> {
    const user = await userDao.findById(adminId, true);
    if (!user || !user.isActive) {
      throw new AppError(404, "Admin account not found", "NOT_FOUND");
    }

    if (user.lockUntil && user.lockUntil.getTime() > Date.now()) {
      throw new AppError(
        423,
        "Account is temporarily locked due to too many failed password attempts. Please try again later.",
        "ACCOUNT_LOCKED"
      );
    }

    const lockExpired = Boolean(
      user.lockUntil && user.lockUntil.getTime() <= Date.now()
    );
    const activeAttempts = lockExpired ? 0 : (user.failedLoginAttempts ?? 0);

    const isMatch = user.passwordHash
      ? await bcrypt.compare(body.currentPassword, user.passwordHash)
      : false;

    if (!isMatch) {
      const nextAttempts = activeAttempts + 1;
      const shouldLock = nextAttempts >= MAX_FAILED_ATTEMPTS;
      const lockUntil = shouldLock ? new Date(Date.now() + LOCK_DURATION_MS) : null;

      await userDao.recordFailedLogin(user._id, nextAttempts, lockUntil);

      if (shouldLock) {
        throw new AppError(
          423,
          "Too many incorrect password attempts. Account locked for 15 minutes.",
          "ACCOUNT_LOCKED"
        );
      }

      throw new AppError(
        401,
        "Current password is incorrect",
        "INVALID_CURRENT_PASSWORD"
      );
    }

    if (body.newPassword === body.currentPassword) {
      if ((user.failedLoginAttempts ?? 0) > 0 || user.lockUntil) {
        await userDao.recordFailedLogin(user._id, 0, null);
      }
      throw new AppError(
        400,
        "New password must be different from your current password",
        "SAME_PASSWORD"
      );
    }

    const newHash = await bcrypt.hash(body.newPassword, BCRYPT_COST);
    const updated = await userDao.updatePasswordHash(user._id, newHash);

    await refreshTokenDao.revokeAllByUserId(user._id);
    await mailerService.sendPasswordChangedNotificationEmail(user.email, user.name);

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "ADMIN_PASSWORD_CHANGE",
      entityType: "auth",
      entityId: adminId,
      before: null,
      after: {
        lastPasswordChangedAt: updated?.lastPasswordChangedAt ?? new Date(),
      },
      ip: ctx.ip,
    });

    return {
      message: "Password changed successfully. Please log in again.",
    };
  },
};
