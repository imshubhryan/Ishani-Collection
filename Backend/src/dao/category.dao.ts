import {
  Category,
  type CategoryDocument,
  type ICategory,
} from "../models/category.model";

export const categoryDao = {
  findAll(): Promise<CategoryDocument[]> {
    return Category.find({}).sort({ sortOrder: 1, name: 1 });
  },

  findActivePublic(): Promise<CategoryDocument[]> {
    return Category.find({ isActive: true })
      .sort({ sortOrder: 1, name: 1 })
      .select("name slug image sortOrder -_id");
  },

  findById(id: string): Promise<CategoryDocument | null> {
    return Category.findById(id);
  },

  findBySlug(slug: string): Promise<CategoryDocument | null> {
    return Category.findOne({ slug });
  },

  create(
    data: Pick<ICategory, "name" | "slug" | "image" | "isActive" | "sortOrder">
  ): Promise<CategoryDocument> {
    return Category.create(data);
  },

  updateById(
    id: string,
    updates: Partial<Pick<ICategory, "name" | "slug" | "image" | "isActive" | "sortOrder">>
  ): Promise<CategoryDocument | null> {
    return Category.findByIdAndUpdate(id, { $set: updates }, { new: true, runValidators: true });
  },

  deleteById(id: string): Promise<CategoryDocument | null> {
    return Category.findByIdAndDelete(id);
  },
};
