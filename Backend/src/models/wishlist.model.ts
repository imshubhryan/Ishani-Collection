import mongoose, { Schema, type HydratedDocument, type Model } from "mongoose";

export interface IWishlistItem {
  userId: mongoose.Types.ObjectId;
  productId: mongoose.Types.ObjectId;
  variantId?: mongoose.Types.ObjectId | null;
  addedAt: Date;
}

export type WishlistItemDocument = HydratedDocument<IWishlistItem>;

const wishlistSchema = new Schema<IWishlistItem>({
  userId: {
    type: Schema.Types.ObjectId,
    ref: "User",
    required: true,
    index: true,
  },
  productId: {
    type: Schema.Types.ObjectId,
    ref: "Product",
    required: true,
  },
  variantId: {
    type: Schema.Types.ObjectId,
    default: null,
  },
  addedAt: {
    type: Date,
    default: Date.now,
    required: true,
  },
});

wishlistSchema.index({ userId: 1, productId: 1 }, { unique: true });

export const WishlistModel: Model<IWishlistItem> = mongoose.model<IWishlistItem>(
  "Wishlist",
  wishlistSchema
);
