import { v2 as cloudinary } from "cloudinary";
import { env } from "../config/env";
import { isValidImageMagicBytes } from "../middlewares/upload.middleware";
import { AppError } from "../types/common";

const CLOUDINARY_UPLOAD_TIMEOUT_MS = 30_000;

const isCloudinaryConfigured = (): boolean =>
  Boolean(
    env.CLOUDINARY_CLOUD_NAME &&
      env.CLOUDINARY_API_KEY &&
      env.CLOUDINARY_API_SECRET
  );

let configured = false;

const ensureConfigured = (): void => {
  if (!isCloudinaryConfigured()) {
    throw new AppError(
      503,
      "Cloudinary is not configured on the server",
      "CLOUDINARY_NOT_CONFIGURED"
    );
  }
  if (!configured) {
    cloudinary.config({
      cloud_name: env.CLOUDINARY_CLOUD_NAME,
      api_key: env.CLOUDINARY_API_KEY,
      api_secret: env.CLOUDINARY_API_SECRET,
      secure: true,
    });
    configured = true;
  }
};

export interface UploadedImageResult {
  url: string;
  publicId: string;
}

export const cloudinaryService = {
  uploadBuffer(
    buffer: Buffer,
    folder = "ishani-collection/fabrics"
  ): Promise<UploadedImageResult> {
    if (!isValidImageMagicBytes(buffer)) {
      return Promise.reject(
        new AppError(
          400,
          "Only valid JPEG, PNG, WEBP, and AVIF image files are allowed",
          "INVALID_FILE_TYPE"
        )
      );
    }
    ensureConfigured();

    return new Promise((resolve, reject) => {
      let settled = false;
      const stream = cloudinary.uploader.upload_stream(
        {
          folder,
          resource_type: "image",
          timeout: CLOUDINARY_UPLOAD_TIMEOUT_MS,
        },
        (error, result) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (error || !result) {
            reject(
              new AppError(
                502,
                error?.message ?? "Failed to upload image to Cloudinary",
                "CLOUDINARY_UPLOAD_FAILED"
              )
            );
            return;
          }
          resolve({
            url: result.secure_url,
            publicId: result.public_id,
          });
        }
      );

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        stream.destroy();
        reject(
          new AppError(
            504,
            "Image upload timed out. Please try again.",
            "CLOUDINARY_TIMEOUT"
          )
        );
      }, CLOUDINARY_UPLOAD_TIMEOUT_MS);

      stream.end(buffer);
    });
  },

  async deleteImage(publicId: string): Promise<void> {
    if (!isCloudinaryConfigured() || !publicId) {
      return;
    }
    ensureConfigured();
    await cloudinary.uploader.destroy(publicId, { resource_type: "image" });
  },

  async deleteImageStrict(publicId: string): Promise<void> {
    if (!publicId) {
      return;
    }
    ensureConfigured();
    const res = (await cloudinary.uploader.destroy(publicId, {
      resource_type: "image",
      invalidate: true,
    })) as { result?: string };
    if (res.result !== "ok" && res.result !== "not found") {
      throw new AppError(
        502,
        `Failed to delete image from Cloudinary (${res.result ?? "unknown"})`,
        "CLOUDINARY_DELETE_FAILED"
      );
    }
  },

  async deleteBannerImage(publicId: string): Promise<void> {
    if (!publicId) {
      return;
    }
    ensureConfigured();
    const res = (await cloudinary.uploader.destroy(publicId, {
      resource_type: "image",
      invalidate: true,
    })) as { result?: string };
    if (res.result !== "ok" && res.result !== "not found") {
      throw new AppError(
        502,
        `Failed to delete banner image from Cloudinary (${res.result ?? "unknown"})`,
        "CLOUDINARY_DELETE_FAILED"
      );
    }
  },

  async deleteProfilePicture(publicId: string): Promise<void> {
    if (!publicId) {
      return;
    }
    ensureConfigured();
    const res = (await cloudinary.uploader.destroy(publicId, {
      resource_type: "image",
      invalidate: true,
    })) as { result?: string };
    if (res.result !== "ok" && res.result !== "not found") {
      throw new AppError(
        502,
        `Failed to delete profile picture from Cloudinary (${res.result ?? "unknown"})`,
        "CLOUDINARY_DELETE_FAILED"
      );
    }
  },
};
