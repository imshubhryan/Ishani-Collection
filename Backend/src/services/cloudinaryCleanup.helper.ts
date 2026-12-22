import mongoose from "mongoose";
import { Banner } from "../models/banner.model";
import { Category } from "../models/category.model";
import { CollectionModel } from "../models/collection.model";
import { Product } from "../models/product.model";
import { cloudinaryService } from "./cloudinary.service";

export const isImageReferencedElsewhere = async (
  publicId: string,
  exclude?: {
    entityType: "product" | "category" | "collection" | "banner";
    entityId: mongoose.Types.ObjectId | string;
  }
): Promise<boolean> => {
  const excludeId =
    exclude && mongoose.isValidObjectId(exclude.entityId)
      ? new mongoose.Types.ObjectId(exclude.entityId)
      : null;

  const [productMatch, categoryMatch, collectionMatch, bannerMatch] = await Promise.all([
    Product.exists({
      ...(exclude?.entityType === "product" && excludeId ? { _id: { $ne: excludeId } } : {}),
      "variants.images.publicId": publicId,
    }),
    Category.exists({
      ...(exclude?.entityType === "category" && excludeId ? { _id: { $ne: excludeId } } : {}),
      "image.publicId": publicId,
    }),
    CollectionModel.exists({
      ...(exclude?.entityType === "collection" && excludeId ? { _id: { $ne: excludeId } } : {}),
      "banner.publicId": publicId,
    }),
    Banner.exists({
      ...(exclude?.entityType === "banner" && excludeId ? { _id: { $ne: excludeId } } : {}),
      "image.publicId": publicId,
    }),
  ]);

  return Boolean(productMatch || categoryMatch || collectionMatch || bannerMatch);
};

export const cleanupReplacedImage = async (params: {
  publicId: string;
  entityType: "product" | "category" | "collection" | "banner";
  entityId: mongoose.Types.ObjectId | string;
  deleteMode?: "strict" | "banner";
}): Promise<void> => {
  const pid = params.publicId.trim();
  if (!pid) return;

  const referenced = await isImageReferencedElsewhere(pid, {
    entityType: params.entityType,
    entityId: params.entityId,
  });

  if (referenced) {
    return;
  }

  try {
    if (params.deleteMode === "banner") {
      await cloudinaryService.deleteBannerImage(pid);
    } else {
      await cloudinaryService.deleteImageStrict(pid);
    }
  } catch (err) {
    console.error("[CloudinaryCleanup] Orphaned image cleanup failed after DB save:", {
      publicId: pid,
      entityType: params.entityType,
      entityId: String(params.entityId),
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
