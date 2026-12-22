import {
  CollectionModel,
  type CollectionDocument,
  type ICollection,
} from "../models/collection.model";

export const collectionDao = {
  findAll(): Promise<CollectionDocument[]> {
    return CollectionModel.find({}).sort({ name: 1 });
  },

  findActivePublic(): Promise<CollectionDocument[]> {
    return CollectionModel.find({ isActive: true })
      .sort({ name: 1 })
      .select("name slug description banner -_id");
  },

  findById(id: string): Promise<CollectionDocument | null> {
    return CollectionModel.findById(id);
  },

  findBySlug(slug: string): Promise<CollectionDocument | null> {
    return CollectionModel.findOne({ slug });
  },

  create(
    data: Pick<ICollection, "name" | "slug" | "description" | "banner" | "isActive">
  ): Promise<CollectionDocument> {
    return CollectionModel.create(data);
  },

  updateById(
    id: string,
    updates: Partial<Pick<ICollection, "name" | "slug" | "description" | "banner" | "isActive">>
  ): Promise<CollectionDocument | null> {
    return CollectionModel.findByIdAndUpdate(
      id,
      { $set: updates },
      { new: true, runValidators: true }
    );
  },

  deleteById(id: string): Promise<CollectionDocument | null> {
    return CollectionModel.findByIdAndDelete(id);
  },
};
