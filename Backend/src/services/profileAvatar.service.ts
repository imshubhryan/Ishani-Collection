import { userDao } from "../dao/user.dao";
import type { UserDocument } from "../models/user.model";
import { AppError } from "../types/common";
import { cloudinaryService } from "./cloudinary.service";

const PROFILE_PICTURES_FOLDER = "ishani-collection/profile-pictures";

export const profileAvatarService = {
  async uploadAvatar(
    userId: string,
    file?: Express.Multer.File
  ): Promise<{ updated: UserDocument; previousPublicId: string | null }> {
    if (!file || !file.buffer) {
      throw new AppError(400, "Please select an image file to upload", "FILE_REQUIRED");
    }

    const existing = await userDao.findById(userId, false);
    if (!existing || !existing.isActive) {
      throw new AppError(404, "Account not found", "NOT_FOUND");
    }

    const previousPublicId = existing.avatarPublicId?.trim() || null;

    // Upload the new picture first so a failed upload never loses the existing photo.
    const uploaded = await cloudinaryService.uploadBuffer(
      file.buffer,
      PROFILE_PICTURES_FOLDER
    );

    const updated = await userDao.updateAvatar(userId, {
      avatarUrl: uploaded.url,
      avatarPublicId: uploaded.publicId,
    });

    if (!updated) {
      await cloudinaryService.deleteImage(uploaded.publicId).catch(() => {});
      throw new AppError(404, "Account not found", "NOT_FOUND");
    }

    if (previousPublicId && previousPublicId !== uploaded.publicId) {
      await cloudinaryService.deleteProfilePicture(previousPublicId).catch((err) => {
        console.error("Failed to remove previous profile picture from Cloudinary:", err);
      });
    }

    return { updated, previousPublicId };
  },

  async removeAvatar(
    userId: string
  ): Promise<{ updated: UserDocument; previousPublicId: string | null }> {
    const existing = await userDao.findById(userId, false);
    if (!existing || !existing.isActive) {
      throw new AppError(404, "Account not found", "NOT_FOUND");
    }

    const previousPublicId = existing.avatarPublicId?.trim() || null;

    if (previousPublicId) {
      await cloudinaryService.deleteProfilePicture(previousPublicId);
    }

    const updated = await userDao.updateAvatar(userId, {
      avatarUrl: null,
      avatarPublicId: null,
    });
    if (!updated) {
      throw new AppError(404, "Account not found", "NOT_FOUND");
    }

    return { updated, previousPublicId };
  },
};
