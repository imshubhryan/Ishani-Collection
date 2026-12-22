import mongoose, { type Types } from "mongoose";
import {
  AddressModel,
  type AddressDocument,
  type AddressLabel,
} from "../models/address.model";

export interface CreateAddressData {
  userId: string | Types.ObjectId;
  fullName: string;
  phone: string;
  houseNumber?: string;
  street?: string;
  locality?: string;
  postOffice?: string;
  line1: string;
  line2: string;
  landmark: string;
  city: string;
  district?: string;
  state: string;
  pincode: string;
  country?: string;
  label: AddressLabel;
  isDefault: boolean;
}

export const addressDao = {
  findByUser(userId: string | Types.ObjectId): Promise<AddressDocument[]> {
    return AddressModel.find({ userId })
      .sort({ isDefault: -1, updatedAt: -1 })
      .exec();
  },

  countByUser(userId: string | Types.ObjectId): Promise<number> {
    return AddressModel.countDocuments({ userId }).exec();
  },

  findOneByUserAndId(
    userId: string | Types.ObjectId,
    id: string
  ): Promise<AddressDocument | null> {
    if (!mongoose.isValidObjectId(id)) {
      return Promise.resolve(null);
    }
    return AddressModel.findOne({ _id: id, userId }).exec();
  },

  create(data: CreateAddressData): Promise<AddressDocument> {
    return AddressModel.create(data);
  },

  async clearDefaultForUser(userId: string | Types.ObjectId): Promise<void> {
    await AddressModel.updateMany(
      { userId, isDefault: true },
      { $set: { isDefault: false } }
    ).exec();
  },

  updateByUserAndId(
    userId: string | Types.ObjectId,
    id: string,
    update: Partial<Omit<CreateAddressData, "userId">>
  ): Promise<AddressDocument | null> {
    if (!mongoose.isValidObjectId(id)) {
      return Promise.resolve(null);
    }
    return AddressModel.findOneAndUpdate(
      { _id: id, userId },
      { $set: update },
      { new: true, runValidators: true }
    ).exec();
  },

  deleteByUserAndId(
    userId: string | Types.ObjectId,
    id: string
  ): Promise<AddressDocument | null> {
    if (!mongoose.isValidObjectId(id)) {
      return Promise.resolve(null);
    }
    return AddressModel.findOneAndDelete({ _id: id, userId }).exec();
  },

  findMostRecentByUser(
    userId: string | Types.ObjectId
  ): Promise<AddressDocument | null> {
    return AddressModel.findOne({ userId }).sort({ updatedAt: -1 }).exec();
  },

  async deleteAllByUser(userId: string | Types.ObjectId): Promise<void> {
    await AddressModel.deleteMany({ userId }).exec();
  },
};
