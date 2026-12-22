import type { RequestHandler } from "express";
import multer from "multer";
import { AppError } from "../types/common";

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/avif",
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: 8,
  },
  fileFilter: (_req, file, callback) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype.toLowerCase())) {
      callback(
        new AppError(
          400,
          "Only JPEG, PNG, WEBP, and AVIF images are allowed",
          "INVALID_FILE_TYPE"
        )
      );
      return;
    }
    callback(null, true);
  },
});

export const isValidImageMagicBytes = (buffer: Buffer): boolean => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return false;
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return true;
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return true;
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return true;
  }
  // AVIF: ....ftypavif / ....ftypavis / ....ftypmif1
  if (buffer.subarray(4, 8).toString("ascii") === "ftyp") {
    const brand = buffer.subarray(8, 12).toString("ascii");
    if (brand === "avif" || brand === "avis" || brand === "mif1") {
      return true;
    }
  }
  return false;
};

const withMagicByteCheck = (multerMiddleware: RequestHandler): RequestHandler => {
  return (req, res, next) => {
    multerMiddleware(req, res, (err) => {
      if (err) {
        next(err);
        return;
      }
      const files: Express.Multer.File[] = [];
      if (req.file) {
        files.push(req.file);
      }
      if (Array.isArray(req.files)) {
        files.push(...req.files);
      }
      for (const file of files) {
        if (!isValidImageMagicBytes(file.buffer)) {
          next(
            new AppError(
              400,
              "Only valid JPEG, PNG, WEBP, and AVIF image files are allowed",
              "INVALID_FILE_TYPE"
            )
          );
          return;
        }
      }
      next();
    });
  };
};

export const uploadImagesMiddleware: RequestHandler = withMagicByteCheck(
  upload.array("images", 8)
);
export const uploadAvatarMiddleware: RequestHandler = withMagicByteCheck(
  upload.single("avatar")
);
