import mongoose, { type Types } from "mongoose";
import { WishlistModel, type WishlistItemDocument } from "../models/wishlist.model";

export const wishlistDao = {
  findByUser(userId: string | Types.ObjectId) {
    return WishlistModel.find({ userId })
      .sort({ addedAt: -1 })
      .populate({
        path: "productId",
        match: { isActive: true, isArchived: { $ne: true } },
        select: "name slug saleUnit minOrderQty orderStep pricePaise mrpPaise variants isActive",
      })
      .exec();
  },

  upsert(
    userId: string | Types.ObjectId,
    productId: string,
    variantId?: string | null
  ): Promise<WishlistItemDocument> {
    return WishlistModel.findOneAndUpdate(
      { userId, productId },
      {
        $set: {
          variantId:
            variantId && mongoose.isValidObjectId(variantId)
              ? new mongoose.Types.ObjectId(variantId)
              : null,
        },
        $setOnInsert: { addedAt: new Date() },
      },
      { new: true, upsert: true }
    ).exec();
  },

  removeByUserAndProduct(
    userId: string | Types.ObjectId,
    productId: string
  ): Promise<WishlistItemDocument | null> {
    if (!mongoose.isValidObjectId(productId)) {
      return Promise.resolve(null);
    }
    return WishlistModel.findOneAndDelete({ userId, productId }).exec();
  },

  async deleteAllByUser(userId: string | Types.ObjectId): Promise<void> {
    await WishlistModel.deleteMany({ userId }).exec();
  },
};
