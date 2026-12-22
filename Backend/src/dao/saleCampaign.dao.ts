import mongoose from "mongoose";
import {
  SaleCampaign,
  type ISaleCampaign,
  type SaleCampaignDocument,
  type SaleCampaignStatus,
} from "../models/saleCampaign.model";

export interface SaleCampaignListFilter {
  search?: string;
  status?: SaleCampaignStatus;
}

export const saleCampaignDao = {
  async findPaginated(
    filter: SaleCampaignListFilter,
    page: number,
    limit: number
  ): Promise<{ items: SaleCampaignDocument[]; total: number }> {
    const query: Record<string, unknown> = { isDeleted: { $ne: true } };

    if (filter.status) {
      query.status = filter.status;
    }

    if (filter.search) {
      const escaped = filter.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      query.$or = [
        { name: { $regex: escaped, $options: "i" } },
        { description: { $regex: escaped, $options: "i" } },
      ];
    }

    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      SaleCampaign.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).exec(),
      SaleCampaign.countDocuments(query).exec(),
    ]);

    return { items, total };
  },

  findById(id: string): Promise<SaleCampaignDocument | null> {
    if (!mongoose.isValidObjectId(id)) {
      return Promise.resolve(null);
    }
    return SaleCampaign.findOne({ _id: id, isDeleted: { $ne: true } }).exec();
  },

  findEligibleActive(now: Date): Promise<SaleCampaignDocument[]> {
    return SaleCampaign.find({
      isDeleted: { $ne: true },
      status: "active",
      startsAt: { $lte: now },
      endsAt: { $gt: now },
    })
      .sort({ createdAt: 1, _id: 1 })
      .exec();
  },

  create(
    data: Omit<ISaleCampaign, "createdAt" | "updatedAt">
  ): Promise<SaleCampaignDocument> {
    return SaleCampaign.create(data);
  },

  updateById(
    id: string,
    updates: Record<string, unknown>
  ): Promise<SaleCampaignDocument | null> {
    return SaleCampaign.findOneAndUpdate(
      { _id: id, isDeleted: { $ne: true } },
      { $set: updates },
      { new: true, runValidators: true }
    ).exec();
  },

  softDeleteById(
    id: string,
    updatedBy: mongoose.Types.ObjectId
  ): Promise<SaleCampaignDocument | null> {
    return SaleCampaign.findOneAndUpdate(
      { _id: id, isDeleted: { $ne: true } },
      { $set: { isDeleted: true, status: "inactive", updatedBy } },
      { new: true }
    ).exec();
  },

  hardDeleteById(id: string): Promise<SaleCampaignDocument | null> {
    return SaleCampaign.findByIdAndDelete(id).exec();
  },
};
