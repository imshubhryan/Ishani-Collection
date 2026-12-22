import { Banner, type BannerDocument, type IBanner } from "../models/banner.model";

export const bannerDao = {
  findAll(): Promise<BannerDocument[]> {
    return Banner.find({}).sort({ placement: 1, sortOrder: 1, createdAt: -1 });
  },

  findActivePublic(now: Date): Promise<BannerDocument[]> {
    return Banner.find({
      isActive: true,
      $and: [
        {
          $or: [
            { startsAt: null },
            { startsAt: { $exists: false } },
            { startsAt: { $lte: now } },
          ],
        },
        {
          $or: [
            { endsAt: null },
            { endsAt: { $exists: false } },
            { endsAt: { $gt: now } },
          ],
        },
      ],
    })
      .sort({ placement: 1, sortOrder: 1, createdAt: -1 })
      .select("_id image title subtitle link placement sortOrder startsAt endsAt");
  },

  findById(id: string): Promise<BannerDocument | null> {
    return Banner.findById(id);
  },

  create(data: Omit<IBanner, "createdAt" | "updatedAt">): Promise<BannerDocument> {
    return Banner.create(data);
  },

  updateById(
    id: string,
    updates: Record<string, unknown>
  ): Promise<BannerDocument | null> {
    return Banner.findByIdAndUpdate(
      id,
      { $set: updates },
      { new: true, runValidators: true }
    );
  },

  deleteById(id: string): Promise<BannerDocument | null> {
    return Banner.findByIdAndDelete(id);
  },
};
